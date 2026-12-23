import type { ImageGenerationGate } from '../shared/contracts.js';
import type { HostImageGenerationRequirement } from './gameHarness.js';
import type { ImageGenerationVerification } from './imageGenerationAttestation.js';

/** Maps only host-private verification output into the Renderer-facing gate. */
export function imageGenerationGateFromVerification(
  verification: ImageGenerationVerification,
): ImageGenerationGate {
  if (verification.ok) {
    return {
      state: 'trusted-referenced',
      relativePaths: [verification.asset.relativePath],
    };
  }
  if (verification.reason === 'missing-production-reference') {
    return {
      state: 'trusted-unreferenced',
      relativePaths: [...verification.candidatePaths],
    };
  }
  return { state: 'missing', relativePaths: [] };
}

export function imageRequirementFromVerification(
  result: ImageGenerationVerification,
): HostImageGenerationRequirement {
  if (result.ok) return { state: 'trusted-and-referenced', relativePath: result.asset.relativePath };
  if (result.reason === 'missing-production-reference') {
    return { state: 'trusted-reference-required', relativePaths: result.candidatePaths };
  }
  return { state: 'fresh-generation-required' };
}
