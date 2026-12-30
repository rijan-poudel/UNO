package np.com.rijanpoudel.uno;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LocalLanPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
