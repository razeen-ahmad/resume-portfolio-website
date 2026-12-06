// Runs before the TypeScript build scripts, which need Node 22's built-in TypeScript support.
// Plain JavaScript on purpose, so it can still explain itself on an older Node.
const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
  console.error(`This project needs Node 22 (this shell has ${process.version}). Run \`nvm use\` in the project folder first.`);
  process.exit(1);
}
