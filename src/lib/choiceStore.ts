import { create } from 'zustand';

export interface ChoiceOption {
  value: string;
  label: string;
  /** One line under the label ("Opens the Uber app"). */
  hint?: string;
}

interface ChoiceRequest {
  title: string;
  message?: string;
  options: readonly ChoiceOption[];
  resolve: (value: string | null) => void;
}

/** The one open choice sheet (see `choose` in ./confirm and ChoiceSheet). */
export const useChoiceStore = create<{
  request: ChoiceRequest | null;
  open: (request: ChoiceRequest) => void;
  answer: (value: string | null) => void;
}>((set, get) => ({
  request: null,
  open: (request) => {
    // A newer choice replaces an unanswered one (that one counts as cancelled).
    get().request?.resolve(null);
    set({ request });
  },
  answer: (value) => {
    const { request } = get();
    if (!request) return;
    set({ request: null });
    request.resolve(value);
  },
}));
