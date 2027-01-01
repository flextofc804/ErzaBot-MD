let chain = Promise.resolve();

export function runSequential(task) {
  const run = chain.then(task, task);
  chain = run.catch(() => {});
  return run;
}
