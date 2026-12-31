import { z } from 'zod';
import {
  BundledProjectSchema,
  CharacterCardSchema,
  DeltaSettlementSchema,
  SkinPackSchema,
  TimelineEventSchema,
  UniversalMapSchema,
  WorldPackSchema,
} from './types';

function safeToJsonSchema(schema: z.ZodTypeAny, title: string): Record<string, unknown> {
  try {
    const out = z.toJSONSchema(schema, { unrepresentable: 'any' }) as Record<string, unknown>;
    return { title, ...out };
  } catch {
    return { title, type: 'object' };
  }
}

export function exportPackJsonSchemas() {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    generator: 'AIRP Visualized Studio (@airp/schema)',
    definitions: {
      WorldPack: safeToJsonSchema(WorldPackSchema, 'WorldPack'),
      SkinPack: safeToJsonSchema(SkinPackSchema, 'SkinPack'),
      UniversalMap: safeToJsonSchema(UniversalMapSchema, 'UniversalMap'),
      CharacterCard: safeToJsonSchema(CharacterCardSchema, 'CharacterCard'),
      TimelineEvent: safeToJsonSchema(TimelineEventSchema, 'TimelineEvent'),
      DeltaSettlement: safeToJsonSchema(DeltaSettlementSchema, 'DeltaSettlement'),
      BundledProject: safeToJsonSchema(BundledProjectSchema, 'BundledProject'),
    },
  };
}
