import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { type ItemsResponse } from "@/api/api-file";

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
};

const hasOverlayOpen = (): boolean =>
  document.querySelector('[role="dialog"], [role="menu"], [role="listbox"], [aria-modal="true"]') !== null;

export function useFileSearch(items: ItemsResponse | undefined, currentPath: string) {
  const [query, setQueryState] = useState("");
  const [caseSensitive, setCaseSensitiveState] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const queryRef = useRef(query);
  queryRef.current = query;
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  const focusInput = useCallback(() => {
    setTimeout(() => {
      const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('[data-file-search-input]'));
      const visibleInput = inputs.find(input => input.offsetParent !== null) ?? inputs.at(0);
      visibleInput?.focus();
    }, 0);
  }, []);

  const closeSearch = useCallback(() => {
    setIsOpen(false);
    setQueryState("");
    setCaseSensitiveState(false);
  }, []);

  const openSearch = useCallback((initialQuery = "") => {
    setIsOpen(true);
    if (typeof initialQuery === "string" && initialQuery) setQueryState(initialQuery);
    focusInput();
  }, [focusInput]);

  const setQuery = useCallback((value: string) => {
    if (value === "") {
      closeSearch();
      return;
    }
    setIsOpen(true);
    setQueryState(value);
  }, [closeSearch]);

  const toggleCaseSensitive = useCallback(() => {
    setCaseSensitiveState(prev => !prev);
  }, []);

  // Reset search state when navigating to another directory.
  useEffect(() => {
    closeSearch();
  }, [currentPath, closeSearch]);

  // Type-to-search and shortcuts: /, Ctrl/Cmd+F, or any printable character.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;

      const active = document.activeElement as HTMLElement | null;
      const activeIsSearchInput = active?.hasAttribute("data-file-search-input") ?? false;

      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "f") {
        if (hasOverlayOpen()) return;
        if (isTypingTarget(e.target) && !activeIsSearchInput) return;
        if (active && isTypingTarget(active) && !activeIsSearchInput) return;
        e.preventDefault();
        setIsOpen(true);
        focusInput();
        return;
      }

      if (isOpenRef.current) {
        const typing = isTypingTarget(e.target) || isTypingTarget(active);
        if (typing && !activeIsSearchInput) return;

        if (e.key === "Escape") {
          e.preventDefault();
          e.stopImmediatePropagation();
          closeSearch();
          return;
        }

        if (e.key === "Backspace") {
          if (typing) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          if (queryRef.current.length <= 1) {
            closeSearch();
          } else {
            setQueryState(queryRef.current.slice(0, -1));
          }
          focusInput();
          return;
        }

        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (typing) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          setQueryState(queryRef.current + e.key);
          focusInput();
        }
        return;
      }

      if (hasOverlayOpen()) return;
      if (isTypingTarget(e.target) || isTypingTarget(active)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "/") {
        e.preventDefault();
        setIsOpen(true);
        focusInput();
        return;
      }

      if (e.key.length === 1 && e.key !== " ") {
        e.preventDefault();
        setIsOpen(true);
        setQueryState(e.key);
        focusInput();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => { window.removeEventListener('keydown', handleKeyDown); };
  }, [closeSearch, focusInput]);

  const isFiltering = query !== "";

  const filteredItems = useMemo<ItemsResponse | undefined>(() => {
    if (!items || !isFiltering) return items;
    const needle = caseSensitive ? query : query.toLowerCase();
    const filtered = (items.items ?? []).filter(item => {
      const name = caseSensitive ? item.name : item.name.toLowerCase();
      return name.includes(needle);
    });
    return { ...items, items: filtered };
  }, [items, isFiltering, query, caseSensitive]);

  return {
    isOpen,
    query,
    caseSensitive,
    isFiltering,
    filteredItems,
    openSearch,
    closeSearch,
    setQuery,
    toggleCaseSensitive,
  };
}
