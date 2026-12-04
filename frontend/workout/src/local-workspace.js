export const workspaceKey = (scope) => "nutrimate-workspace-v2:" + scope;
export function readWorkspace(scope, storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage.getItem(workspaceKey(scope)) || "null");
    return value?.version === 2 && (value.draft || value.submission)
      ? value
      : null;
  } catch {
    return null;
  }
}
export function writeWorkspace(
  scope,
  value,
  storage = globalThis.localStorage,
) {
  try {
    storage.setItem(
      workspaceKey(scope),
      JSON.stringify({ version: 2, ...value }),
    );
    return true;
  } catch {
    return false;
  }
}
export function clearWorkspace(scope, storage = globalThis.localStorage) {
  try {
    storage.removeItem(workspaceKey(scope));
    return true;
  } catch {
    return false;
  }
}
