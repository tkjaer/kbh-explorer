/** The `javascript:` loader that injects the hosted bookmarklet script into kbhbilleder.dk. */
export function loaderBookmarklet(appUrl: string): string {
  const u = JSON.stringify(appUrl);
  return (
    'javascript:(()=>{if(location.hostname!=="kbhbilleder.dk"){alert("Open kbhbilleder.dk first, then click this bookmark.");return}' +
    `window.__KBHX_APP=${u};var s=document.createElement("script");s.src=${u}+"bookmarklet.js?t="+Date.now();document.body.appendChild(s)})()`
  );
}
