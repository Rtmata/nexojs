/**
 * boat in the browser: the client router. It takes the routes
 * (`routes().get(…)`, or any `{ match }`) and the URL source the app
 * picks; reactivity arrives as a value. It imports neither omino nor
 * connector.
 */
export * from './pieces/not-found'
export * from './pieces/router'
export * from './pieces/routes'
export * from './pieces/sources'
