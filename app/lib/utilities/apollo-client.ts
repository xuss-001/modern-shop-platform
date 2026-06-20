import "client-only";
import { ApolloClient, InMemoryCache, createHttpLink } from "@apollo/client";
import { setContext } from "@apollo/client/link/context";
import { onError } from "@apollo/client/link/error";
import { Observable } from "@apollo/client/utilities";
import { signOut } from "next-auth/react";
import axios from "axios";

import tokenManager from "./TokenManager";

const GET_ACCESS_TOKEN = `
  mutation {
    refreshAccessToken {
      access_token
    }
  }
`;

interface RefreshTokenResponse {
  data: {
    refreshAccessToken: {
      access_token: string;
    };
  };
  errors?: Array<{ message: string }>;
}

const createAuthRefreshLink = () => {
  let isRefreshing = false;
  let refreshSubscribers: ((token: string) => void)[] = [];

  const refreshToken = async (): Promise<string> => {
    try {
      const response = await axios.post<RefreshTokenResponse>(
        process.env.NEXT_PUBLIC_GRAPHQL_ENDPOINT!,
        { query: GET_ACCESS_TOKEN },
        { withCredentials: true }
      );

      if (response.data.errors) {
        throw new Error("Token refresh failed");
      }

      const newToken = response.data.data.refreshAccessToken.access_token;
      tokenManager.setAccessToken(newToken);
      return newToken;
    } catch (_error) {
      throw new Error("Token refresh failed");
    }
  };

  return onError(({ graphQLErrors, networkError, operation, forward }) => {
    if (
      (graphQLErrors?.some(
        (err) => err.extensions?.code === "UNAUTHENTICATED"
      ) ||
        (networkError &&
          "statusCode" in networkError &&
          networkError.statusCode === 401)) &&
      !operation.getContext().retry
    ) {
      operation.setContext({ retry: true });

      if (!isRefreshing) {
        isRefreshing = true;
        return new Observable((observer) => {
          refreshToken()
            .then((newToken) => {
              tokenManager.setAccessToken(newToken);

              refreshSubscribers.forEach((callback) => callback(newToken));
              refreshSubscribers = [];

              const oldHeaders = operation.getContext().headers;
              operation.setContext({
                headers: {
                  ...oldHeaders,
                  authorization: `Bearer ${newToken}`,
                },
              });
              forward(operation).subscribe(observer);
            })
            .catch((error) => {
              tokenManager.clearAccessToken();
              tokenManager.setLogOut(true);
              refreshSubscribers = [];
              void signOut({ callbackUrl: "/auth" });
              observer.error(error);
            })
            .finally(() => {
              isRefreshing = false;
            });
        });
      }

      return new Observable((observer) => {
        refreshSubscribers.push((newToken) => {
          const oldHeaders = operation.getContext().headers;
          operation.setContext({
            headers: {
              ...oldHeaders,
              authorization: `Bearer ${newToken}`,
            },
          });
          forward(operation).subscribe(observer);
        });
      });
    }
    return forward(operation);
  });
};

const apolloClient = new ApolloClient({
  link: createAuthRefreshLink().concat(
    setContext((_, { headers }) => {
      const token = tokenManager.getAccessToken();
      return {
        headers: {
          ...headers,
          authorization: token ? `Bearer ${token}` : "",
        },
      };
    }).concat(
      createHttpLink({
        uri: process.env.NEXT_PUBLIC_GRAPHQL_ENDPOINT,
        credentials: "include",
      })
    )
  ),
  cache: new InMemoryCache(),
});

export default apolloClient;
