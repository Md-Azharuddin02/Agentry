export default function Progress({ done, total }: { done: number; total: number }) {
  return (
    <span className="progress">
      <span className="progress-track" aria-hidden>
        <span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
      </span>
      {done} of {total}
    </span>
  );
}
