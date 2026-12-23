import { createContext } from 'react';

/** 弹层挂载点；默认是 body，在 shadow root 里使用时要换成里面的节点，否则拿不到样式。 */
export const PopContainerContext = createContext<HTMLElement | null>(null);
