/** Initials on a tint that stays the same for the same person. Decorative: the name is always beside it. */
export default function Avatar({ id, name }: { id: number; name: string }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0])
    .join('');
  return (
    <span className={`avatar avatar-${id % 5}`} aria-hidden>
      {initials.toUpperCase()}
    </span>
  );
}
