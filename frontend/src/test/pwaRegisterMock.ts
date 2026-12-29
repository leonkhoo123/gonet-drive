// The production virtual module exports this hook name.
// eslint-disable-next-line react-x/no-unnecessary-use-prefix
export function useRegisterSW() {
  return {
    updateServiceWorker: () => Promise.resolve(undefined),
    needRefresh: false,
    offlineReady: false,
  };
}
