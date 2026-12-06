import { combineReducers, configureStore } from "@reduxjs/toolkit";
import site from "./slices/siteSlice";
import auth from "./slices/authSlice";
import checkout from "./slices/checkoutSlice";
import forms from "./slices/formsSlice";
import manage from "./slices/manageSlice";
import account from "./slices/accountSlice";
import admin from "./slices/adminSlice";
import grid from "./slices/gridSlice";

export const rootReducer = combineReducers({ site, auth, checkout, forms, manage, account, admin, grid });

export function makeStore(preloadedState?: Partial<ReturnType<typeof rootReducer>>) {
  return configureStore({ reducer: rootReducer, preloadedState: preloadedState as any });
}

export const store = makeStore();

export type RootState = ReturnType<typeof rootReducer>;
export type AppStore = ReturnType<typeof makeStore>;
export type AppDispatch = AppStore["dispatch"];
