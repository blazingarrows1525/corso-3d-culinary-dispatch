import type { Camera, Scene } from "three";
import { Pass } from "three/examples/jsm/postprocessing/Pass.js";

export class GTAOPass extends Pass {
  constructor(scene: Scene, camera: Camera, width?: number, height?: number, parameters?: object, aoParameters?: object, pdParameters?: object);
  static OUTPUT: Record<"Off" | "Default" | "Diffuse" | "Depth" | "Normal" | "AO" | "Denoise", number>;
  output: number;
  blendIntensity: number;
  updateGtaoMaterial(parameters: Record<string, number | boolean>): void;
  updatePdMaterial(parameters: Record<string, number | boolean>): void;
  dispose(): void;
}
