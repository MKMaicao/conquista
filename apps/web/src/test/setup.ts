import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { useEntryStore } from "../entry-store";

class ResizeObserverMock {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
}

// JSDOM não implementa SVGAnimatedRect (o "viewBox" de um <svg>), usado pelo d3-zoom
// (Bloco 4.3, mapa da partida) para calcular a área padrão de zoom/pan a partir do atributo
// viewBox — sem isso, `d3.zoom()(svg)` lança "Cannot read properties of undefined (reading
// 'baseVal')" ao montar o componente do mapa em teste.
if (
  typeof SVGElement !== "undefined" &&
  !Object.getOwnPropertyDescriptor(SVGElement.prototype, "viewBox")
) {
  Object.defineProperty(SVGElement.prototype, "viewBox", {
    configurable: true,
    get(this: SVGElement) {
      const raw = this.getAttribute("viewBox");
      const [x, y, width, height] = raw ? raw.split(/[\s,]+/).map(Number) : [0, 0, 0, 0];
      return { baseVal: { x: x || 0, y: y || 0, width: width || 0, height: height || 0 } };
    },
  });
}

// @testing-library/user-event constrói eventos de mouse sintéticos sem `view`
// (fica `null`), o que é válido pelo spec mas quebra o d3-drag (usado pelo d3-zoom
// para pan/arrastar o mapa da partida, Bloco 4.3): `nodrag.js` acessa
// `view.document.documentElement` e lança "Cannot read properties of null (reading
// 'document')". Navegadores reais sempre populam `view` com a window do documento
// em eventos disparados por interação real; aqui garantimos o mesmo padrão quando
// o getter instalado pelo user-event resolveria para `null`/`undefined`.
const originalDefineProperty = Object.defineProperty;
Object.defineProperty = ((target: object, property: PropertyKey, descriptor: PropertyDescriptor) => {
  if (
    property === "view" &&
    typeof Event !== "undefined" &&
    target instanceof Event &&
    descriptor &&
    typeof descriptor.get === "function" &&
    descriptor.get() == null
  ) {
    return originalDefineProperty(target, property, { ...descriptor, get: () => window, configurable: true });
  }
  return originalDefineProperty(target, property, descriptor);
}) as typeof Object.defineProperty;

afterEach(() => {
  cleanup();
  useEntryStore.getState().reset();
});
