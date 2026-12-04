import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import type { Booking, Order } from "@shared/api";
import { api, formatAxiosError } from "@/lib/api";

export type AccountBooking = Booking & { manage_url: string | null };
type State = { orders: Order[]; bookings: AccountBooking[]; loadingOrders: boolean; loadingBookings: boolean; error: string | null; loadedOrders: boolean; loadedBookings: boolean };
const initialState: State = { orders: [], bookings: [], loadingOrders: false, loadingBookings: false, error: null, loadedOrders: false, loadedBookings: false };

export const fetchMyOrders = createAsyncThunk("account/orders", async (_: void, { rejectWithValue }) => {
  try {
    return (await api.get<{ orders: Order[] }>("/me/orders")).data.orders;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

export const fetchMyBookings = createAsyncThunk("account/bookings", async (_: void, { rejectWithValue }) => {
  try {
    return (await api.get<{ bookings: AccountBooking[] }>("/me/bookings")).data.bookings;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

const accountSlice = createSlice({
  name: "account",
  initialState,
  reducers: {},
  extraReducers: (b) => {
    b.addCase(fetchMyOrders.pending, (s) => {
      s.loadingOrders = true;
    })
      .addCase(fetchMyOrders.fulfilled, (s, a) => {
        s.loadingOrders = false;
        s.loadedOrders = true;
        s.orders = a.payload;
      })
      .addCase(fetchMyOrders.rejected, (s, a) => {
        s.loadingOrders = false;
        s.error = a.payload as string;
      })
      .addCase(fetchMyBookings.pending, (s) => {
        s.loadingBookings = true;
      })
      .addCase(fetchMyBookings.fulfilled, (s, a) => {
        s.loadingBookings = false;
        s.loadedBookings = true;
        s.bookings = a.payload;
      })
      .addCase(fetchMyBookings.rejected, (s, a) => {
        s.loadingBookings = false;
        s.error = a.payload as string;
      });
  },
});

export default accountSlice.reducer;
