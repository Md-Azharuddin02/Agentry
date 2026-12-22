/** Placeholder bar. Put aria-busy on the region that is loading. */
export default function Skeleton({ width = '60%' }: { width?: string }) {
  return <span className="skeleton" style={{ width }} />;
}
