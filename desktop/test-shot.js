// Dev helper: launch with xvfb, wait, screenshot window to shots/<name>.png, then quit.
const { app } = require('electron');
const name = process.env.SHOT_NAME || 'shot';
const wait = +(process.env.SHOT_WAIT || 9000);
app.once('browser-window-created', (_e, w) => {
  w.webContents.once('did-finish-load', () => {});
  setTimeout(async () => {
    const img = await w.webContents.capturePage();
    require('fs').writeFileSync(__dirname + '/shots/' + name + '.png', img.toPNG());
    console.log('URL=' + w.webContents.getURL(), 'TITLE=' + w.getTitle(), 'SIZE=' + w.getSize());
    console.log('NODE_IN_PAGE=' + await w.webContents.executeJavaScript('typeof require + "/" + typeof process + "/" + typeof window.guildHall'));
    app.quit();
  }, wait);
});
require('./main.js');
