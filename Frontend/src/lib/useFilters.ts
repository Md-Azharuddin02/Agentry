import { useSearchParams } from 'react-router';

/** Search and filter values kept in the URL, so a filtered list can be shared and survives going back. */
export function useFilters() {
  const [params, setParams] = useSearchParams();
  return {
    get: (key: string) => params.get(key) ?? '',
    set: (key: string, value: string) =>
      setParams(
        (current) => {
          if (value) current.set(key, value);
          else current.delete(key);
          return current;
        },
        { replace: true },
      ),
    clear: () => setParams({}, { replace: true }),
    active: params.size > 0,
  };
}
