import { Head, Html, Main, NextScript } from "next/document";

// Runs before the page paints so the stored theme is applied without a flash.
const THEME_SCRIPT = `(function(){try{var m=document.cookie.match(/(?:^|;\\s*)lantern-theme=(dark|light)/);var t=m?m[1]:(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.setAttribute("data-theme",t);}catch(e){}})();`;

export default function Document() {
  return (
    <Html lang="en">
      <Head>
        <link href="/lantern.svg" rel="icon" type="image/svg+xml" />
        <link href="/favicon.ico" rel="alternate icon" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
