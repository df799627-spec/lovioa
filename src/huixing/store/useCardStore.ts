import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { type CardType } from '../components/chat/cards/RichCardRenderer';

export interface CardState {
  id: string;
  messageId: string;
  /** Chat session that produced this card. Project scope alone is not enough. */
  sessionId?: string;
  projectId: string;
  type: CardType;
  status: 'generating' | 'ready' | 'confirmed' | 'rejected' | 'error';
  data: any;
  confirmedAt?: number;
  updatedAt: number;
}

interface CardStore {
  cards: Record<string, CardState>;
  cardsByProject: Record<string, Record<string, CardState>>;
  activeProjectId: string | null;
  setActiveProject: (projectId: string | null) => void;
  getCard: (cardId: string) => CardState | undefined;
  setCard: (cardId: string, state: Partial<CardState>) => void;
  setCardStatus: (cardId: string, status: CardState['status']) => void;
  updateCardData: (cardId: string, data: Record<string, unknown>) => void;
  removeCard: (cardId: string) => void;
  getCardsByMessage: (messageId: string) => CardState[];
  getCardsByType: (type: CardState['type']) => CardState[];
  getConfirmedCards: (type?: CardState['type']) => CardState[];
  getRecentCards: (limit?: number) => CardState[];
  clearProjectCards: (projectId: string) => void;
  reset: () => void;
}

const GLOBAL_PROJECT_KEY = '__global__';

function projectKey(projectId: string | null | undefined): string {
  return String(projectId || '').trim() || GLOBAL_PROJECT_KEY;
}

function groupCards(cards: Record<string, CardState>): Record<string, Record<string, CardState>> {
  const grouped: Record<string, Record<string, CardState>> = {};
  for (const [id, card] of Object.entries(cards)) {
    const key = projectKey(card.projectId);
    (grouped[key] ??= {})[id] = card;
  }
  return grouped;
}

export const useCardStore = create<CardStore>()(
  persist(
    (set, get) => ({
      cards: {},
      cardsByProject: {},
      activeProjectId: null,

      setActiveProject: (projectId: string | null) => {
        const nextProjectId = String(projectId || '').trim() || null;
        set((state) => {
          if (state.activeProjectId === nextProjectId) return state;
          const buckets = { ...state.cardsByProject };
          const currentKey = projectKey(state.activeProjectId);
          if (Object.keys(state.cards).length > 0) {
            buckets[currentKey] = state.cards;
          }
          const nextCards = nextProjectId
            ? (buckets[projectKey(nextProjectId)] ?? {})
            : (buckets[GLOBAL_PROJECT_KEY] ?? {});
          return {
            activeProjectId: nextProjectId,
            cards: nextCards,
            cardsByProject: buckets,
          };
        });
      },

      getCard: (cardId: string) => {
        return get().cards[cardId];
      },

      setCard: (cardId: string, state: Partial<CardState>) => {
        const current = get();
        const existingCard = current.cards[cardId];
        const incomingProjectId = String(
          state.projectId ?? existingCard?.projectId ?? current.activeProjectId ?? '',
        ).trim();
        const activeProjectId = current.activeProjectId ?? (incomingProjectId || null);
        if (activeProjectId && incomingProjectId && incomingProjectId !== activeProjectId) {
          return;
        }
        const resolvedProjectId = incomingProjectId || activeProjectId || '';
        const now = Date.now();

        if (existingCard) {
          const hasChanges = Object.entries(state).some(([key, value]) => {
            if (key === 'updatedAt') return false;
            return !Object.is(existingCard[key as keyof CardState], value);
          });
          if (!hasChanges) return;

          set((s) => {
            const cards = {
              ...s.cards,
              [cardId]: {
                ...existingCard,
                ...state,
                projectId: resolvedProjectId,
                updatedAt: now,
              },
            };
            return {
              cards,
              activeProjectId,
              cardsByProject: {
                ...s.cardsByProject,
                [projectKey(activeProjectId)]: cards,
              },
            };
          });
        } else {
          const newCard: CardState = {
            id: cardId,
            messageId: state.messageId ?? '',
            type: state.type ?? 'progress',
            status: state.status ?? 'generating',
            data: state.data ?? {},
            ...state,
            projectId: resolvedProjectId,
            updatedAt: now,
          };
          set((s) => {
            const cards = {
              ...s.cards,
              [cardId]: newCard,
            };
            return {
              cards,
              activeProjectId,
              cardsByProject: {
                ...s.cardsByProject,
                [projectKey(activeProjectId)]: cards,
              },
            };
          });
        }
      },

      setCardStatus: (cardId: string, status: CardState['status']) => {
        const current = get();
        const existingCard = current.cards[cardId];
        if (!existingCard) return;

        const now = Date.now();
        const updates: Partial<CardState> = {
          status,
          updatedAt: now,
        };

        // Set confirmedAt timestamp when card is confirmed
        if (status === 'confirmed') {
          updates.confirmedAt = now;
        }

        set((s) => {
          const cards = {
            ...s.cards,
            [cardId]: {
              ...existingCard,
              ...updates,
            },
          };
          return {
            cards,
            cardsByProject: {
              ...s.cardsByProject,
              [projectKey(s.activeProjectId)]: cards,
            },
          };
        });
      },

      updateCardData: (cardId: string, data: Record<string, unknown>) => {
        const current = get();
        const existingCard = current.cards[cardId];
        if (!existingCard) return;

        set((s) => {
          const cards = {
            ...s.cards,
            [cardId]: {
              ...existingCard,
              data: {
                ...existingCard.data,
                ...data,
              },
              updatedAt: Date.now(),
            },
          };
          return {
            cards,
            cardsByProject: {
              ...s.cardsByProject,
              [projectKey(s.activeProjectId)]: cards,
            },
          };
        });
      },

      removeCard: (cardId: string) => {
        set((s) => {
          const { [cardId]: _, ...remaining } = s.cards;
          return {
            cards: remaining,
            cardsByProject: {
              ...s.cardsByProject,
              [projectKey(s.activeProjectId)]: remaining,
            },
          };
        });
      },

      getCardsByMessage: (messageId: string) => {
        const cards: Record<string, CardState> = get().cards;
        return Object.values(cards).filter((card: CardState) => card.messageId === messageId);
      },

      getCardsByType: (type: CardType) => {
        const cards: Record<string, CardState> = get().cards;
        return Object.values(cards).filter((card: CardState) => card.type === type);
      },

      getConfirmedCards: (type?: CardState['type']) => {
        const cards: Record<string, CardState> = get().cards;
        return Object.values(cards).filter((card: CardState) => {
          if (card.status !== 'confirmed') return false;
          if (type && card.type !== type) return false;
          return true;
        });
      },

      getRecentCards: (limit?: number) => {
        const cards: Record<string, CardState> = get().cards;
        return Object.values(cards)
          .sort((a: CardState, b: CardState) => b.updatedAt - a.updatedAt)
          .slice(0, limit || 10);
      },

      clearProjectCards: (projectId: string) => {
        set((s) => {
          const buckets = { ...s.cardsByProject };
          delete buckets[projectKey(projectId)];
          return s.activeProjectId === projectId
            ? { cards: {}, cardsByProject: buckets }
            : { cardsByProject: buckets };
        });
      },

      reset: () => {
        localStorage.removeItem('card-store');
        set({ cards: {}, cardsByProject: {}, activeProjectId: null });
      },
    }),
    {
      name: 'card-store',
      partialize: (state) => {
        const buckets = { ...state.cardsByProject };
        if (Object.keys(state.cards).length > 0) {
          buckets[projectKey(state.activeProjectId)] = state.cards;
        }
        return {
          activeProjectId: state.activeProjectId,
          cardsByProject: buckets,
        };
      },
      merge: (persisted: any, current: CardStore) => {
        const persistedBuckets = persisted?.cardsByProject;
        const buckets = persistedBuckets && typeof persistedBuckets === 'object'
          ? persistedBuckets
          : persisted?._grouped && typeof persisted._grouped === 'object'
            ? persisted._grouped
            : groupCards(persisted?.cards ?? {});
        const activeProjectId = String(persisted?.activeProjectId || '').trim() || null;
        return {
          ...current,
          activeProjectId,
          cardsByProject: buckets,
          cards: activeProjectId
            ? (buckets[projectKey(activeProjectId)] ?? {})
            : (buckets[GLOBAL_PROJECT_KEY] ?? {}),
        };
      },
      storage: {
        getItem: (name) => {
          const str = localStorage.getItem(name);
          return str ? JSON.parse(str) : null;
        },
        setItem: (name, value) => {
          localStorage.setItem(name, JSON.stringify(value));
        },
        removeItem: (name) => {
          localStorage.removeItem(name);
        },
      },
    }
  )
);

export default useCardStore;
