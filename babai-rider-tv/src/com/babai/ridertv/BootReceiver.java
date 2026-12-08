package com.babai.ridertv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Opens the rider screen when the TV powers on, and again after an update. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        try {
            c.startActivity(new Intent(c, RiderActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Throwable ignored) {
        }
    }
}
