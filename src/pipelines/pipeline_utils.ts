import { pipelineClassOf } from "../loaders/hub.ts";
import type { ForCheckpoint } from "../loaders/registry.ts";
import type { PipelineAvailability } from "./availability.ts";
import { PIPELINES } from "./registry.ts";
import { openLocalFolder, type LocalFolder } from "../utils/io/local-folder.ts";

type Pipelines = typeof PIPELINES;
type PipelineOptions = { [Name in keyof Pipelines]: NonNullable<Parameters<Pipelines[Name]["from_pretrained"]>[1]> };
type PipelineClasses = { [Name in keyof Pipelines]: Pipelines[Name]["prototype"] };
type LocalFolderOptions = Omit<PipelineOptions["Flux2KleinPipeline"], "fetch">;

/** `DiffusionPipeline.from_pretrained`'s options: for a supported repo id written as a literal,
 *  those of that checkpoint's pipeline; for any other string, those of any of the pipelines. */
export type PipelineOptionsOf<Id extends string> = ForCheckpoint<Id, PipelineOptions>;

/** Any pipeline `DiffusionPipeline.from_pretrained` loads; tell them apart with `instanceof`. */
export type AnyDiffusionPipeline = PipelineClasses[keyof PipelineClasses];

/** What `DiffusionPipeline.from_pretrained` resolves to: for a supported repo id written as a
 *  literal, that checkpoint's pipeline (never, for a modular one); for any other string, a
 *  pipeline to tell apart with `instanceof`. */
export type PipelineOf<Id extends string> = ForCheckpoint<Id, PipelineClasses>;

function pipelineClass(path: string, className: unknown): Pipelines[keyof Pipelines] {
  if (typeof className === "string" && Object.hasOwn(PIPELINES, className)) return PIPELINES[className as keyof Pipelines];
  if (String(className).endsWith("ModularPipeline")) throw new Error(`${path} is a modular pipeline: load it with ModularPipeline`);
  throw new Error(`${path} is a ${String(className)}, which is not supported`);
}

/** A picked folder holds a Bonsai checkpoint: the only one read from a folder so far. */
async function localFolderPipeline(folder: LocalFolder, given: object = {}) {
  const { root, fetch } = openLocalFolder(folder);
  const options = { ...given, fetch };
  const className = await pipelineClassOf(root, options, "standard");
  if (className !== "Flux2KleinPipeline") {
    throw new Error(`A selected folder can only hold a Flux2KleinPipeline checkpoint, not ${String(className)}`);
  }
  return { root, options, pipeline: PIPELINES.Flux2KleinPipeline };
}

export class DiffusionPipeline {
  private constructor() {}

  /** As in Diffusers, the pipeline the checkpoint's `model_index.json` names. */
  static async from_pretrained<Id extends string>(pretrained_model_name_or_path: Id, given?: PipelineOptionsOf<Id>): Promise<PipelineOf<Id>>;
  static async from_pretrained(folder: LocalFolder, given?: LocalFolderOptions): Promise<PipelineClasses["Flux2KleinPipeline"]>;
  static async from_pretrained(pretrained_model_name_or_path: string | LocalFolder, given?: object): Promise<unknown> {
    if (typeof pretrained_model_name_or_path !== "string") {
      const { root, options, pipeline } = await localFolderPipeline(pretrained_model_name_or_path, given);
      return pipeline.from_pretrained(root, options);
    }
    return DiffusionPipeline.#fromPath(pretrained_model_name_or_path, given ?? {});
  }

  static async #fromPath(pretrained_model_name_or_path: string, given: object): Promise<unknown> {
    const options: PipelineOptions[keyof PipelineOptions] = given;
    const className = await pipelineClassOf(pretrained_model_name_or_path, options, "standard");
    const pipeline = pipelineClass(pretrained_model_name_or_path, className);
    return await (pipeline.from_pretrained as (path: string, options: object) => Promise<unknown>)(pretrained_model_name_or_path, options);
  }

  /** Resolve the pipeline and report whether the device supports the checkpoint. */
  static async checkAvailability(pretrained_model_name_or_path: string | LocalFolder, options: { revision?: string; gguf_file?: string } = {}): Promise<PipelineAvailability> {
    try {
      if (typeof pretrained_model_name_or_path !== "string") {
        const { root, options: loadOptions, pipeline } = await localFolderPipeline(pretrained_model_name_or_path);
        return await pipeline.checkAvailability(root, loadOptions);
      }
      const className = await pipelineClassOf(pretrained_model_name_or_path, options, "standard");
      return await pipelineClass(pretrained_model_name_or_path, className).checkAvailability(pretrained_model_name_or_path, options);
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  /** As in Python, a pipeline `from_pretrained` loads is a DiffusionPipeline; a modular pipeline is not. */
  static [Symbol.hasInstance](value: unknown): boolean {
    return Object.values(PIPELINES).some((pipeline) => value instanceof pipeline);
  }
}
