let initialized = false;
try {
  initialized = db.adminCommand({ replSetGetStatus: 1 }).ok === 1;
} catch (error) {
  if (error.code !== 94) throw error;
}
if (!initialized) {
  const initiated = rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "mongo:27017" }] });
  if (!initiated.ok && initiated.code !== 23) quit(1);
}
for (let attempt = 0; attempt < 60; attempt++) {
  if (db.hello().isWritablePrimary && db.hello().setName === "rs0") quit(0);
  sleep(1000);
}
quit(1);
