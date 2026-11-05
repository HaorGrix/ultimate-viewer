/** True when `version` is older than `minimum`. Compares major.minor.patch numerically. */
export function isOlderThan(version: string, minimum: string): boolean {
    const a = version.split('.').map((p) => parseInt(p, 10) || 0);
    const b = minimum.split('.').map((p) => parseInt(p, 10) || 0);
    for (let i = 0; i < 3; i++) {
        const x = a[i] ?? 0;
        const y = b[i] ?? 0;
        if (x !== y) return x < y;
    }
    return false;
}
