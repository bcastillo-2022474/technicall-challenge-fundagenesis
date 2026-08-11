import type { Result } from "neverthrow";
import type { Context } from "@server/kernel/context.js";
import type { InfraError, ValidationError } from "@server/kernel/errors.js";
import type { DictamenRepo } from "@server/origination/repo/dictamen-repo.js";

export function initConfirmDictamen(deps: { dictamenRepo: DictamenRepo }) {
  return (ctx: Context, id_dictamen: string): Result<{ estado: "EN_FIRME" }, ValidationError | InfraError> => {
    return deps.dictamenRepo.confirm(ctx, id_dictamen);
  };
}

export type ConfirmDictamen = ReturnType<typeof initConfirmDictamen>;
