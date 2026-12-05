import { Injectable } from '@nestjs/common';
import { Tool } from '@nestjs/mcp';
import { z } from 'zod';
import { SearchResults, SearchService } from '../search/search.service.js';

const searchSchema = z.object({
  query: z
    .string()
    .min(1)
    .describe('Free-text query matched against asset names, descriptions, notes, tags, serial numbers, locations and document OCR text'),
  limit: z.number().int().positive().max(50).nullish().describe('Maximum hits per section, default 10'),
});

@Injectable()
export class SearchTools {
  constructor(private readonly search: SearchService) {}

  @Tool({
    name: 'search',
    description:
      'Full-text search (tool name: "search") across assets and their documents, including OCR text of receipts. Use it first to find asset ids, then get_asset for details. Example queries: "ibanez warranty", "paragon 2024", "drone motors".',
    inputSchema: searchSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  })
  async searchAssets(input: z.infer<typeof searchSchema>): Promise<SearchResults> {
    return this.search.search(input.query, input.limit ?? 10);
  }
}