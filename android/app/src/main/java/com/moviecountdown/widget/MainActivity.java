package com.moviecountdown.widget;

import com.getcapacitor.BridgeActivity;
import com.moviecountdown.widget.widget.CountdownWidget;
import android.os.Bundle;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WidgetRefreshPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
        CountdownWidget.updateAllWidgets(this);
        CountdownWidget.scheduleUpdates(this);
    }
}
