#!/usr/bin/env node
// Runs the bundled CLI: `npx github:iambriansreed/cdcm dev`
import { run } from './cdcm.js';

try {
    process.exitCode = await run(process.argv.slice(2));
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
