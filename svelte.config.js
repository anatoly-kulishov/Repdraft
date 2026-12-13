import adapterNode from '@sveltejs/adapter-node';
import adapterVercel from '@sveltejs/adapter-vercel';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** E2E keeps a local Node bundle (`node build`); production deploys to Vercel. */
const useNodeAdapter = process.env.E2E === '1' || process.env.ADAPTER === 'node';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		adapter: useNodeAdapter
			? adapterNode({
					out: 'build',
					precompress: true
				})
			: adapterVercel(),
		// ponytail: prerender only explicit public routes — do not crawl into /exercise/*
		prerender: {
			crawl: false,
			handleUnseenRoutes: 'ignore'
		},
		serviceWorker: {
			register: process.env.NODE_ENV === 'production'
		}
	}
};

export default config;
