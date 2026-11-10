/** The longest editor name the page will show in a button label. */
export const MAX_APP_NAME = 40;

/** The running editor's name (vscode.env.appName) made safe to put in a button label: no control or markup characters, length limited. */
export function sanitizeAppName(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    return raw.replace(/[\u0000-\u001f\u007f<>&"]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_APP_NAME);
}
