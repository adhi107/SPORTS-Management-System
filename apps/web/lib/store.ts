import { create } from "zustand";

type MarketplaceState = {
  city: string;
  setCity: (city: string) => void;
};

export const useMarketplace = create<MarketplaceState>((set) => ({
  city: "",
  setCity: city => set({ city }),
}));
