/**
 * Returns up to two uppercase initials from a user's display name for avatars.
 * @param {string | undefined | null} name
 * @returns {string}
 */
export function getUserInitials(name) {
  if (!name || typeof name !== 'string') {
    return '?';
  }
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
