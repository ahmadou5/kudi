export function getApiBaseUrl() {
  return (
    process.env.KUDI_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'https://api.usekudi.fun'
  ).replace(/\/+$/, '');
}

export function getApiReachabilityMessage(error: unknown) {
  const detail = error instanceof Error ? ` (${error.message})` : '';
  return `Admin API is unreachable at ${getApiBaseUrl()}. Check KUDI_API_URL on the admin app and make sure the API service is deployed.${detail}`;
}
