declare module 'stylis' {
  export interface Element {
    type: string;
    value: string;
    props: string[] | string;
    children: Element[] | string;
  }
  export function compile(value: string): Element[];
  export function serialize(children: Element[], callback: (element: Element, index: number, children: Element[], callback: unknown) => string): string;
  export function stringify(element: Element, index: number, children: Element[], callback: unknown): string;
}
