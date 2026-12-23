class TenantRepository:
    def __init__(self, db, tenant_id: str, session=None):
        if not tenant_id:
            raise ValueError("Tenant scope is required")
        self.db = db
        self.tenant_id = tenant_id
        self.session = session

    def scope(self, criteria):
        return {"$and": [{"tenant_id": self.tenant_id}, criteria]}

    async def one(self, collection, **criteria):
        return await self.db[collection].find_one(self.scope(criteria), session=self.session)

    def find(self, collection, criteria=None):
        return self.db[collection].find(self.scope(criteria or {}), session=self.session)

    async def insert(self, collection, document):
        await self.db[collection].insert_one(
            {**document, "tenant_id": self.tenant_id},
            session=self.session,
        )

    async def patch(self, collection, criteria, values, *, increment=None):
        if any(key == "tenant_id" or key.startswith("tenant_id.") for key in (*values, *(increment or {}))):
            raise ValueError("Tenant ownership is immutable")
        update = {"$set": values} if values else {}
        if increment:
            update["$inc"] = increment
        return await self.db[collection].update_one(self.scope(criteria), update, session=self.session)

    async def remove(self, collection, criteria):
        return await self.db[collection].delete_many(self.scope(criteria), session=self.session)

    async def count(self, collection, criteria=None):
        return await self.db[collection].count_documents(self.scope(criteria or {}), session=self.session)
