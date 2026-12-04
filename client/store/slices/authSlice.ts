import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import type { Actor, AuthResponse, AuthUser, OtpRequestBody } from "@shared/api";
import { api, formatAxiosError } from "@/lib/api";

type ActorState = {
  user: AuthUser | null;
  /** /auth/me has been answered at least once (signed in or not). */
  bootstrapped: boolean;
  loadingMe: boolean;
  /** Email the code was sent to (step 2 of the login). */
  pendingEmail: string | null;
  requesting: boolean;
  verifying: boolean;
  error: string | null;
};

const blank = (): ActorState => ({ user: null, bootstrapped: false, loadingMe: false, pendingEmail: null, requesting: false, verifying: false, error: null });
type State = Record<Actor, ActorState>;
const initialState: State = { customer: blank(), admin: blank() };

export const fetchMe = createAsyncThunk("auth/me", async (actor: Actor) => {
  try {
    return (await api.get<AuthResponse>("/auth/me", { params: actor === "admin" ? { actor } : {} })).data.user;
  } catch {
    return null;
  }
});

export const requestOtp = createAsyncThunk("auth/request", async (body: OtpRequestBody, { rejectWithValue }) => {
  try {
    await api.post("/auth/otp/request", body);
    return body.email.trim().toLowerCase();
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

export const verifyOtp = createAsyncThunk("auth/verify", async (body: { email: string; code: string; actor: Actor }, { rejectWithValue }) => {
  try {
    return (await api.post<AuthResponse>("/auth/otp/verify", body)).data.user;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

export const logout = createAsyncThunk("auth/logout", async (actor: Actor) => {
  await api.post("/auth/logout", { actor }).catch(() => undefined);
  return actor;
});

export const updateProfile = createAsyncThunk("auth/profile", async (body: { first_name: string; last_name: string; phone: string }, { rejectWithValue }) => {
  try {
    return (await api.patch<AuthResponse>("/me/profile", body)).data.user;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    resetOtp(s, a: { payload: Actor }) {
      s[a.payload].pendingEmail = null;
      s[a.payload].error = null;
    },
  },
  extraReducers: (b) => {
    b.addCase(fetchMe.pending, (s, a) => {
      s[a.meta.arg].loadingMe = true;
    })
      .addCase(fetchMe.fulfilled, (s, a) => {
        const st = s[a.meta.arg];
        st.loadingMe = false;
        st.bootstrapped = true;
        st.user = a.payload;
      })
      .addCase(requestOtp.pending, (s, a) => {
        const st = s[a.meta.arg.actor];
        st.requesting = true;
        st.error = null;
      })
      .addCase(requestOtp.fulfilled, (s, a) => {
        const st = s[a.meta.arg.actor];
        st.requesting = false;
        st.pendingEmail = a.payload;
      })
      .addCase(requestOtp.rejected, (s, a) => {
        const st = s[a.meta.arg.actor];
        st.requesting = false;
        st.error = a.payload as string;
      })
      .addCase(verifyOtp.pending, (s, a) => {
        const st = s[a.meta.arg.actor];
        st.verifying = true;
        st.error = null;
      })
      .addCase(verifyOtp.fulfilled, (s, a) => {
        const st = s[a.meta.arg.actor];
        st.verifying = false;
        st.user = a.payload;
        st.bootstrapped = true;
        st.pendingEmail = null;
      })
      .addCase(verifyOtp.rejected, (s, a) => {
        const st = s[a.meta.arg.actor];
        st.verifying = false;
        st.error = a.payload as string;
      })
      .addCase(logout.fulfilled, (s, a) => {
        s[a.payload] = { ...blank(), bootstrapped: true };
      })
      .addCase(updateProfile.fulfilled, (s, a) => {
        s.customer.user = a.payload;
      });
  },
});

export const { resetOtp } = authSlice.actions;
export default authSlice.reducer;
