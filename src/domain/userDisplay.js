export function disambiguateUsers(users = []) {
  const byName = new Map();
  for (const user of users) {
    const name = user?.username;
    const uid = user?.authorUid;
    if (!name || !uid) continue;
    if (!byName.has(name)) byName.set(name, new Set());
    byName.get(name).add(uid);
  }
  const dupes = new Set(
    [...byName.entries()].filter(([, uids]) => uids.size > 1).map(([name]) => name),
  );
  return user => {
    const name = user?.username || 'Student';
    if (user?.official) return name;
    return dupes.has(name) && user?.authorUid ? `${name} #${user.authorUid.slice(-4)}` : name;
  };
}
