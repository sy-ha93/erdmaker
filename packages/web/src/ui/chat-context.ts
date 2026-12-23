import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { ChatState, ChatStore } from '../chat/chat';

/** The chat, or `null` where the app is drawn without one (tests). */
export const ChatContext = createContext<ChatStore | null>(null);

/** Part of the chat's state; render only where `ChatContext` holds one. */
export function useChat<T>(selector: (state: ChatState) => T): T {
  const store = useContext(ChatContext);
  if (store === null) throw new Error('No chat: render inside ChatContext');
  return useStore(store, selector);
}
