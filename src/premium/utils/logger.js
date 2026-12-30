import chalk from 'chalk';

export const logOk = (...a) => console.log(chalk.green('[premium] ✔'), ...a);
export const logError = (...a) => console.log(chalk.red('[premium] ✖'), ...a);
export const logInfo = (...a) => console.log(chalk.cyan('[premium] ℹ'), ...a);
export const logWarn = (...a) => console.log(chalk.yellow('[premium] ⚠'), ...a);
