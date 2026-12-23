from ..core.config import settings
from ..core.database import utcnow
from ..core.security import hasher

DEMO_PERSONA_EMAILS = {
    name: f"{name}@demo.sportiva.test" for name in ("admin", "guest", "superadmin")
}

SPORTS = [
    ("cricket", "Cricket", "cricket"),
    ("badminton", "Badminton", "badminton"),
    ("football", "Football", "football"),
    ("tennis", "Tennis", "tennis"),
    ("pickleball", "Pickleball", "tennis"),
    ("basketball", "Basketball", ""),
    ("swimming", "Swimming", ""),
    ("box-cricket", "Box cricket", "cricket"),
    ("futsal", "Futsal", "football"),
    ("table-tennis", "Table tennis", ""),
    ("volleyball", "Volleyball", ""),
    ("padel", "Padel", ""),
    ("squash", "Squash", ""),
    ("hockey", "Hockey", ""),
    ("golf", "Golf", ""),
    ("snooker", "Snooker", ""),
    ("billiards", "Billiards", ""),
    ("gym", "Gym", ""),
    ("yoga", "Yoga", ""),
    ("fitness", "Fitness", ""),
    ("athletics", "Athletics", ""),
    ("skating", "Skating", ""),
    ("archery", "Archery", ""),
    ("martial-arts", "Martial arts", ""),
    ("esports", "E-sports", ""),
]
TENANTS = [
    ("green-arena", "Green Arena", "basic"),
    ("smash-sports", "Smash Sports Club", "professional"),
    ("victory-academy", "Victory Sports Academy", "academy"),
    ("elite-sports", "Elite Sports Network", "enterprise"),
]
VENUES = [
    (
        "green-arena",
        "green-arena-turf",
        "Green Arena Turf",
        "Gachibowli",
        "Hyderabad",
        ["cricket", "football"],
        "cricket",
        90000,
        "approval",
        False,
        [78.3489, 17.4401],
        12,
    ),
    (
        "smash-sports",
        "smash-sports-club",
        "Smash Sports Club",
        "Kondapur",
        "Hyderabad",
        ["badminton"],
        "badminton",
        55000,
        "instant",
        True,
        [78.3614, 17.4638],
        11,
    ),
    (
        "elite-sports",
        "elite-football-arena",
        "Elite Football Arena",
        "Jubilee Hills",
        "Hyderabad",
        ["football"],
        "football",
        120000,
        "instant",
        False,
        [78.4106, 17.4327],
        10,
    ),
    (
        "victory-academy",
        "victory-tennis-academy",
        "Victory Tennis Academy",
        "Madhapur",
        "Hyderabad",
        ["tennis"],
        "tennis",
        75000,
        "hold",
        False,
        [78.3934, 17.4498],
        9,
    ),
    (
        "smash-sports",
        "smash-pickleball",
        "Smash Pickleball Club",
        "Whitefield",
        "Bengaluru",
        ["pickleball"],
        "tennis",
        65000,
        "instant",
        False,
        [77.7499, 12.9698],
        8,
    ),
    (
        "elite-sports",
        "elite-training-pitch",
        "Elite Training Pitch",
        "Powai",
        "Mumbai",
        ["football"],
        "football",
        115000,
        "approval",
        False,
        [72.905, 19.124],
        7,
    ),
]
OWNER_PERMISSIONS = [
    "bookings.view",
    "bookings.accept",
    "bookings.reject",
    "bookings.cancel",
    "bookings.check_in",
    "bookings.start",
    "bookings.complete",
    "bookings.no_show",
    "bookings.reschedule",
    "resources.manage",
    "invoices.manage",
    "payments.manage",
]


async def seed(db):
    cfg = settings()
    if cfg.app_env != "development" or not cfg.development_seed:
        raise RuntimeError("Development seed is disabled.")
    password = hasher.hash(cfg.seed_password)
    for order, (slug, name, photo) in enumerate(SPORTS):
        await db.sports.update_one(
            {"_id": slug},
            {
                "$setOnInsert": {
                    "slug": slug,
                    "name": name,
                    "icon": slug,
                    "image": f"/images/{photo}.webp" if photo else "",
                    "order": order,
                    "active": True,
                }
            },
            upsert=True,
        )
    for tenant_id, label, persona in TENANTS:
        await db.tenants.update_one(
            {"_id": tenant_id},
            {
                "$setOnInsert": {
                    "slug": tenant_id,
                    "name": label,
                    "active": True,
                    "persona": persona,
                    "plan": persona,
                    "modules": ["bookings", "resources", "invoices", "payments"],
                    "booking_modes": ["approval", "hold", "instant"],
                    "created_at": utcnow(),
                }
            },
            upsert=True,
        )
        owner_role = f"{tenant_id}:owner"
        await db.roles.update_one(
            {"_id": owner_role},
            {
                "$setOnInsert": {
                    "tenant_id": tenant_id,
                    "name": "Tenant owner",
                    "permissions": OWNER_PERMISSIONS,
                }
            },
            upsert=True,
        )
        await db.memberships.update_one(
            {"_id": f"{tenant_id}:primary"},
            {
                "$setOnInsert": {
                    "tenant_id": tenant_id,
                    "active": True,
                    "user_id": f"owner-{tenant_id}",
                    "role_id": owner_role,
                }
            },
            upsert=True,
        )
        await user(db, f"owner-{tenant_id}", f"{tenant_id}@sportiva.test", f"{label} Owner", password)
        await db.branches.update_one(
            {"_id": f"{tenant_id}:main"},
            {
                "$setOnInsert": {
                    "tenant_id": tenant_id,
                    "name": "Main branch",
                    "active": True,
                }
            },
            upsert=True,
        )
    await user(
        db, "developer-admin", "admin@sportiva.test", "Platform Administrator", password, ["platform.manage"]
    )
    await user(db, "developer-customer", "player@sportiva.test", "Demo Player", password)
    demo_password = hasher.hash("12345")
    for name, email in DEMO_PERSONA_EMAILS.items():
        permissions = ["platform.manage"] if name == "superadmin" else []
        await user(db, f"demo-persona-{name}", email, name, demo_password, permissions, demo_persona=True)
    await db.memberships.update_one(
        {"_id": "green-arena:demo-admin"},
        {
            "$setOnInsert": {
                "tenant_id": "green-arena",
                "active": True,
                "user_id": "demo-persona-admin",
                "role_id": "green-arena:owner",
            }
        },
        upsert=True,
    )
    for (
        tenant,
        venue_id,
        name,
        area,
        city,
        sports,
        photo,
        rate,
        mode,
        indoors,
        coordinates,
        featured,
    ) in VENUES:
        asset_key = f"/images/{photo}.webp"
        await db.venues.update_one(
            {"_id": venue_id},
            {
                "$setOnInsert": {
                    "tenant_id": tenant,
                    "branch_id": f"{tenant}:main",
                    "slug": venue_id,
                    "name": name,
                    "city": city,
                    "area": area,
                    "address": f"{area}, {city}",
                    "sports": sports,
                    "image": asset_key,
                    "description": f"Book your next game at {name} in {area}. Browse live court and turf availability and pay at the venue.",
                    "amenities": ["Changing rooms", "Drinking water", "Free parking", "Floodlights"],
                    "price_from": rate,
                    "indoors": indoors,
                    "location": {"type": "Point", "coordinates": coordinates},
                    "timezone": "Asia/Kolkata",
                    "featured": featured,
                    "published": True,
                    "development": True,
                }
            },
            upsert=True,
        )
        for number in (1, 2):
            resource_id = f"{venue_id}-{number}"
            label = "Turf" if photo in {"cricket", "football"} else "Court"
            await db.resources.update_one(
                {"_id": resource_id},
                {
                    "$setOnInsert": {
                        "tenant_id": tenant,
                        "venue_id": venue_id,
                        "name": f"{label} {number}",
                        "sports": sports,
                        "mode": mode,
                        "timezone": "Asia/Kolkata",
                        "capacity": 24,
                        "exclusive": True,
                        "units": [resource_id],
                        "hourly_rate": rate,
                        "min_minutes": 30,
                        "max_minutes": 120,
                        "hours": {str(day): [["06:00", "23:00"]] for day in range(7)},
                        "lead_minutes": 15,
                        "active": True,
                        "version": 1,
                        "hold_minutes": 15,
                        "approval_minutes": 120,
                    }
                },
                upsert=True,
            )


async def user(db, user_id, email, name, password, permissions=None, *, demo_persona=False):
    await db.users.update_one(
        {"_id": user_id},
        {
            "$setOnInsert": {
                "email": email,
                "name": name,
                "password": password,
                "email_verified": True,
                "active": True,
                "created_at": utcnow(),
                "platform_permissions": permissions or [],
                "demo_persona": demo_persona,
            }
        },
        upsert=True,
    )
