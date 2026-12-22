export function userTagForUid(uid) {
  if (typeof uid !== 'string' || !uid) return '0000';
  let hash = 2166136261;
  for (let i = 0; i < uid.length; i += 1) {
    hash ^= uid.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(36).padStart(4, '0').slice(-4).toLowerCase();
}

export function formatUserDisplay(user) {
  const name = user?.username || 'Student';
  if (user?.official === true) return name;
  const uid = user?.authorUid || user?.uid || user?.id;
  const tag = user?.authorTag || user?.tag || (uid ? userTagForUid(uid) : '');
  return tag ? `${name} #${tag}` : name;
}
