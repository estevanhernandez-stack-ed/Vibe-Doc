'use strict';

// Ask the npm registry, at most once a day and in the background, whether a
// newer engine exists. Plain JavaScript on purpose: TypeScript compiles
// import() to require() in this CommonJS package, and update-notifier is an
// ES module that older Node versions cannot require().
module.exports = function checkForUpdate(pkg) {
  import('update-notifier')
    .then(({ default: updateNotifier }) =>
      updateNotifier({
        pkg,
        updateCheckInterval: 1000 * 60 * 60 * 24, // 24 hours
      }).notify({ defer: true, isGlobal: true })
    )
    .catch(() => {
      // An update check must never block the CLI.
    });
};
