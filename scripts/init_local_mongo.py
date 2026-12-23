import time

from pymongo import MongoClient
from pymongo.errors import AutoReconnect, OperationFailure

with MongoClient("mongodb://127.0.0.1:27028/?directConnection=true", serverSelectionTimeoutMS=2000) as client:
    for attempt in range(45):
        try:
            hello = client.admin.command("hello")
            if hello.get("setName") == "rs0" and hello.get("isWritablePrimary"):
                print("Sportiva development replica set is ready.")
                break
            if not hello.get("setName"):
                client.admin.command("replSetInitiate", {
                    "_id": "rs0", "members": [{"_id": 0, "host": "127.0.0.1:27028"}],
                })
        except AutoReconnect:
            pass
        except OperationFailure as exc:
            if exc.code != 23:
                raise
        time.sleep(1)
    else:
        raise SystemExit("Sportiva development replica set did not become writable.")
