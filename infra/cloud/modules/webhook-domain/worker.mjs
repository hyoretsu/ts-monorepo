/* global URL, fetch, Request */
// Forwards every request (method, headers, body and query string unchanged) to the Lambda function URL, so the public
// hostname survives replacing the function. Lambda function URLs cannot take a custom domain themselves. The public URL is
// `https://<host>/<source>`: the worker prepends the `/webhooks` prefix the Lambda serves (never twice).
export default {
	async fetch(request, env) {
		const target = new URL(env.FUNCTION_URL);
		const url = new URL(request.url);
		url.protocol = target.protocol;
		url.host = target.host;
		if (url.pathname !== "/webhooks" && !url.pathname.startsWith("/webhooks/")) {
			url.pathname = `/webhooks${url.pathname}`;
		}
		return fetch(new Request(url, request));
	},
};
