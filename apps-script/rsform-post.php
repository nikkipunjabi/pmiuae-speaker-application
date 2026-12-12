<?php
/*
 * RSForm! Pro › Form Properties › PHP Scripts
 * Paste into: "Script called after form has been processed"
 * (paste the code only, without the opening "<?php" line above)
 *
 * Sends each submission to the Apps Script web app. Replaces
 * "Post to Location", which fails on this server with
 * "HTTP/2 stream 1 was not closed cleanly: PROTOCOL_ERROR":
 * here the request is forced to HTTP/1.1.
 *
 * Fill in the two values below. After that, set
 * Post to Location › Enabled = No so it is not sent twice.
 */
$pmiuaeUrl    = 'PASTE_APPS_SCRIPT_EXEC_URL';
$pmiuaeSecret = 'PASTE_FORM_KEY';

$pmiuaeForm = isset($_POST['form']) && is_array($_POST['form']) ? $_POST['form'] : array();
$pmiuaeGet = function ($k) use ($pmiuaeForm) {
    $x = isset($pmiuaeForm[$k]) ? $pmiuaeForm[$k] : '';
    return is_array($x) ? implode(', ', $x) : (string) $x;
};
$pmiuaeData = array(
    'secret'      => $pmiuaeSecret,
    'name'        => $pmiuaeGet('name'),
    'email'       => $pmiuaeGet('email'),
    'linkedin'    => $pmiuaeGet('linkedin'),
    'phone'       => $pmiuaeGet('phone'),
    'about'       => $pmiuaeGet('about-you'),
    'topic'       => $pmiuaeGet('talk-about'),
    'description' => $pmiuaeGet('takeaways'),
    'relevance'   => $pmiuaeGet('audience'),
    'video'       => $pmiuaeGet('video'),
    'mode'        => $pmiuaeGet('mode'),
);
try {
    $pmiuaeCh = curl_init($pmiuaeUrl);
    curl_setopt_array($pmiuaeCh, array(
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => http_build_query($pmiuaeData),
        CURLOPT_HTTP_VERSION   => CURL_HTTP_VERSION_1_1,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => false, // Apps Script saves first, then redirects; no need to follow
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT        => 30,
    ));
    curl_exec($pmiuaeCh);
    curl_close($pmiuaeCh);
} catch (Exception $pmiuaeErr) {
    // Never block the speaker's submission; RSForm still stores it.
}
