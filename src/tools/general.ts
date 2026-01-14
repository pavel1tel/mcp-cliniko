import { z } from 'zod';
import { ClinikoClient } from '../cliniko-client.js';

export function registerGeneralTools(server: any, client: ClinikoClient) {
    server.tool('get_resource_from_link', {
        description: 'Fetch a resource from a full Cliniko API URL (e.g. from "links.self" fields in responses). Automatically handles authentication.',
        inputSchema: {
            type: 'object',
            properties: {
                url: { type: 'string', description: 'The absolute URL to fetch (e.g. https://api.uk3.cliniko.com/v1/...)' }
            },
            required: ['url']
        },
    }, async ({ url }: { url: string }) => {
        try {
            // Validate that the URL is a Cliniko API URL to prevent SSRF
            const urlObj = new URL(url);
            if (!urlObj.hostname.endsWith('cliniko.com')) {
                throw new Error('Invalid URL: Only cliniko.com URLs are allowed');
            }

            // We need to access the client's request method or use a new public method
            // Since request is private, we will add a public method to cliniko-client.ts 
            // or we can use the private request method if we cast to any (not ideal)
            // Implementation plan: add getAbsoluteUrl to ClinikoClient first.

            const response = await client.getAbsoluteUrl(url);

            return {
                content: [{
                    type: 'text',
                    text: JSON.stringify(response, null, 2)
                }]
            };
        } catch (error) {
            throw new Error(`Failed to fetch resource: ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
    });
}
