import { useCallback } from "react";
import { useReactFlow } from "reactflow";
import { activeYjsRef, sanitizeNodeForYjs } from "../yjsBridge";

// Helper hook for updating node label directly on the canvas
export const useNodeLabelUpdater = (id: string) => {
  const { setNodes } = useReactFlow();
  return useCallback((val: string) => {
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id === id) {
          const updated = {
            ...n,
            data: { ...n.data, label: val }
          };
          if (activeYjsRef.nodes) {
            activeYjsRef.nodes.set(n.id, sanitizeNodeForYjs(updated));
          }
          return updated;
        }
        return n;
      })
    );
  }, [id, setNodes]);
};
