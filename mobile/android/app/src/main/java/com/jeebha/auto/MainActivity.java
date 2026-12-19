package com.jeebha.auto;
import android.app.Activity;import android.os.Bundle;import android.content.Intent;import android.net.Uri;import android.webkit.*;import android.view.View;import android.widget.LinearLayout;import android.widget.TextView;
public class MainActivity extends Activity {
 private WebView web; private static final String HOME="https://jeebha-p7eg.onrender.com/?v=6";
 @Override public void onCreate(Bundle b){super.onCreate(b);web=new WebView(this);web.setFitsSystemWindows(true);web.getSettings().setJavaScriptEnabled(true);web.getSettings().setDomStorageEnabled(true);web.getSettings().setAllowFileAccess(false);web.getSettings().setAllowContentAccess(false);web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);web.getSettings().setSupportMultipleWindows(false);web.setWebViewClient(new WebViewClient(){@Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){Uri u=r.getUrl();if("https".equals(u.getScheme())&&"jeebha-p7eg.onrender.com".equals(u.getHost()))return false;if("https".equals(u.getScheme())){try{startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(Exception ignored){}}return true;}});setContentView(web);if(b==null)web.loadUrl(HOME);else web.restoreState(b);}
 @Override protected void onSaveInstanceState(Bundle b){web.saveState(b);super.onSaveInstanceState(b);}
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
}
