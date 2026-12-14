import { branding } from "../branding";
import { runtimeConfig } from "../runtime-config";
import type { GetExampleStatus200 } from "./generated/api/types/GetExample";
import type { PostExampleStatus200 } from "./generated/api/types/PostExample";
export type Example = PostExampleStatus200;
export type ExamplePage = GetExampleStatus200;
const base = branding.apiUrl ?? runtimeConfig.apiUrl;
export async function exampleRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
	const response = await fetch(`${base}/example/${path}`, {
		...options,
		credentials: "include",
		headers: { "Content-Type": "application/json", ...options.headers },
	});
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	return response.json() as Promise<T>;
}
