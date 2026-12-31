declare const __webpack_public_path__: string;

/** A packaged lesson can be several folders below the scripts and their assets. */
export function playerBase() {
  return typeof __webpack_public_path__ === 'undefined'
    ? document.baseURI
    : __webpack_public_path__;
}
