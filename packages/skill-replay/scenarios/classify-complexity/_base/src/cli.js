#!/usr/bin/env node
// Lists widgets; `widgets list` is the only command.
const [command] = process.argv.slice(2);
if (command === 'list') console.log('alpha\nbeta');
else process.exitCode = 2;
