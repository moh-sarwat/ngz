// Whether a box is open somewhere on the screen: the boxes under a list entry (`x`/`t`/`p`/`d`),
// the status box (`s`) and the project form (add or rename). The palette doesn't open over one
// (ADR-0028 §19), so what was typed there is never lost and two boxes are never stacked.
import { createContext, type ReactNode, type RefObject, useContext, useEffect } from "react";

const OpenBoxes = createContext<RefObject<number> | undefined>(undefined);

/** Counts the boxes open inside it in `count`; the screens read it when a key asks. */
export function OpenBoxProvider({
  count,
  children,
}: {
  count: RefObject<number>;
  children: ReactNode;
}) {
  return <OpenBoxes.Provider value={count}>{children}</OpenBoxes.Provider>;
}

/** Marks a box open while the component calling it is shown. Outside a provider, nothing. */
export function useOpenBox(): void {
  const count = useContext(OpenBoxes);
  useEffect(() => {
    if (count === undefined) return;
    count.current += 1;
    return () => {
      count.current -= 1;
    };
  }, [count]);
}
