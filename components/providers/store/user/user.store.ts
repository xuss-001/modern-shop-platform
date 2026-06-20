import { signOut } from "next-auth/react";
import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";

import type { UserAuthType } from "@/app/lib/types/users.db.types";
import { deleteCookies } from "@/app/lib/utilities/cookies";
import tokenManager from "@/app/lib/utilities/TokenManager";

import { useCartStore } from "../cart/cart.store";
import { useWishlistStore } from "../wishlist/wishlist.store";

interface InitialState {
  user: UserAuthType | null;
}
const initialState: InitialState = {
  user: null,
};
export const useUserStore = create<InitialState>()(
  subscribeWithSelector(() => initialState)
);

export const updateUser = (newUser: UserAuthType | null) => {
  useUserStore.setState({ user: newUser });
};

async function revokeServerSessions(): Promise<void> {
  try {
    const token = tokenManager.getAccessToken();
    if (!token) return;

    await fetch("/api/v1/auth/refresh-token", {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    // Best-effort: if the API call fails (e.g. token already expired),
    // we still proceed with local cleanup
  }
}

export const logOutUser = async () => {
  await revokeServerSessions();

  await Promise.all([signOut(), deleteCookies("refreshAccessToken")]);

  updateUser(null);
  useCartStore.setState({ cartItems: [] });
  useCartStore.persist.clearStorage();
  useWishlistStore.setState({ wishlist: { items: [], _id: "" } });
  tokenManager.clearAccessToken();
};
