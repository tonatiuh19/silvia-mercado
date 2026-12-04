import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import type { AvailabilityResponse, Booking, ManageBookingResponse } from "@shared/api";
import { api, formatAxiosError } from "@/lib/api";

type State = {
  data: ManageBookingResponse | null;
  loading: boolean;
  error: string | null;
  availability: AvailabilityResponse | null;
  loadingSlots: boolean;
  acting: boolean;
  actionError: string | null;
  lastAction: "cancelled" | "rescheduled" | null;
};
const initialState: State = { data: null, loading: false, error: null, availability: null, loadingSlots: false, acting: false, actionError: null, lastAction: null };

export const fetchManagedBooking = createAsyncThunk("manage/fetch", async (token: string, { rejectWithValue }) => {
  try {
    return (await api.get<ManageBookingResponse>(`/bookings/manage/${encodeURIComponent(token)}`)).data;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e, "errors.bookingNotFound"));
  }
});

export const fetchManageAvailability = createAsyncThunk("manage/availability", async (q: { token: string; from: string; days?: number }, { rejectWithValue }) => {
  try {
    return (await api.get<AvailabilityResponse>(`/bookings/manage/${encodeURIComponent(q.token)}/availability`, { params: { from: q.from, days: q.days ?? 14 } })).data;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

export const cancelManagedBooking = createAsyncThunk("manage/cancel", async (q: { token: string; reason: string }, { rejectWithValue }) => {
  try {
    return (await api.post<{ booking: Booking }>(`/bookings/manage/${encodeURIComponent(q.token)}/cancel`, { reason: q.reason })).data.booking;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

export const rescheduleManagedBooking = createAsyncThunk("manage/reschedule", async (q: { token: string; starts_at: string }, { rejectWithValue }) => {
  try {
    return (await api.post<{ booking: Booking }>(`/bookings/manage/${encodeURIComponent(q.token)}/reschedule`, { starts_at: q.starts_at })).data.booking;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

const manageSlice = createSlice({
  name: "manage",
  initialState,
  reducers: {},
  extraReducers: (b) => {
    b.addCase(fetchManagedBooking.pending, (s) => {
      s.loading = true;
      s.error = null;
    })
      .addCase(fetchManagedBooking.fulfilled, (s, a) => {
        s.loading = false;
        s.data = a.payload;
      })
      .addCase(fetchManagedBooking.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload as string;
      })
      .addCase(fetchManageAvailability.pending, (s) => {
        s.loadingSlots = true;
      })
      .addCase(fetchManageAvailability.fulfilled, (s, a) => {
        s.loadingSlots = false;
        s.availability = a.payload;
      })
      .addCase(fetchManageAvailability.rejected, (s) => {
        s.loadingSlots = false;
      });
    for (const [thunk, kind] of [
      [cancelManagedBooking, "cancelled"],
      [rescheduleManagedBooking, "rescheduled"],
    ] as const) {
      b.addCase(thunk.pending, (s) => {
        s.acting = true;
        s.actionError = null;
      })
        .addCase(thunk.fulfilled, (s, a) => {
          s.acting = false;
          s.lastAction = kind;
          if (s.data) s.data = { ...s.data, booking: a.payload, can_change: kind === "rescheduled" };
        })
        .addCase(thunk.rejected, (s, a) => {
          s.acting = false;
          s.actionError = a.payload as string;
        });
    }
  },
});

export default manageSlice.reducer;
