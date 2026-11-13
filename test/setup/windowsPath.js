// On Windows the CI shell is Git Bash, whose GNU tar reads "C:\..." as a remote host. The tests expect the bsdtar that
// ships with Windows, so its folder goes first on the PATH.
if (process.platform === 'win32' && process.env.SystemRoot) {
    const system32 = `${process.env.SystemRoot}\\System32`;
    const key = Object.keys(process.env).find((name) => name.toLowerCase() === 'path') ?? 'PATH';
    process.env[key] = `${system32};${process.env[key] ?? ''}`;
}
