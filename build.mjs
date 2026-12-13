import path from 'node:path'
export default async function () {
  const svgImports = { name: 'svg-imports', setup(build) { build.onResolve({ filter: /\.svg\?raw$/ }, args => ({ path: path.resolve(args.resolveDir, args.path.slice(0, -4)) })) } }
  // Archive previews never ask css-tree for a source map, so its source-map-js dependency stays out of the bundle.
  const noCssSourceMaps = { name: 'no-css-source-maps', setup(build) {
    build.onResolve({ filter: /^\.\/sourceMap\.js$/ }, args => /[\\/]css-tree[\\/]lib[\\/]generator$/.test(args.resolveDir) ? { path: 'css-tree-source-map', namespace: 'no-css-source-maps' } : undefined)
    build.onLoad({ filter: /.*/, namespace: 'no-css-source-maps' }, () => ({ contents: "export function generateSourceMap() { throw new Error('CSS source maps are not bundled') }", loader: 'js' }))
  } }
  return { loader: { '.css': 'text', '.svg': 'text' }, plugins: [svgImports, noCssSourceMaps], backendOptions: { loader: { '.svg': 'text' }, plugins: [svgImports] } }
}
