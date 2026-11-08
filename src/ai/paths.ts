/** A workspace folder as the path code needs it: its display name and its URI path (forward slashes). */
export interface FolderInfo {
    name: string;
    path: string;
}

const lastSegment = (path: string): string => path.split('/').filter(Boolean).pop() ?? path;

/**
 * The path to show an agent: relative to the workspace folder that contains the file (prefixed with the folder name
 * when several folders are open), else just the file name. Computed from the document's own URI path, never from
 * anything the page sent.
 */
export function relativeToWorkspace(documentPath: string, folders: readonly FolderInfo[]): string {
    const name = lastSegment(documentPath);
    const folder = folders
        .filter((f) => documentPath === f.path || documentPath.startsWith(f.path.endsWith('/') ? f.path : f.path + '/'))
        .sort((a, b) => b.path.length - a.path.length)[0];
    if (!folder || documentPath === folder.path) return name;
    const relative = documentPath.slice(folder.path.length).replace(/^\/+/, '');
    return folders.length > 1 ? `${folder.name}/${relative}` : relative;
}
