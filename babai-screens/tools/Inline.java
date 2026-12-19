import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

/** Builds the app's own copy of a Console screen page: the shared stylesheet and script are put inside it,
 *  so the screen starts without the Console serving them. Usage: Inline page.html common.css common.js out.html */
public class Inline {
    static String read(String p) throws Exception { return new String(Files.readAllBytes(Paths.get(p)), StandardCharsets.UTF_8); }

    public static void main(String[] a) throws Exception {
        String page = read(a[0]), css = read(a[1]), js = read(a[2]);
        String linkTag = "<link rel=\"stylesheet\" href=\"/screens/common.css\">", scriptTag = "<script src=\"/screens/common.js\"></script>";
        if (!page.contains(linkTag) || !page.contains(scriptTag)) throw new IllegalStateException("page has no common.css / common.js tags");
        if (js.contains("</script")) throw new IllegalStateException("common.js contains </script");
        page = page.replace(linkTag, "<style>" + css + "</style>").replace(scriptTag, "<script>" + js + "</script>");
        Files.write(Paths.get(a[3]), page.getBytes(StandardCharsets.UTF_8));
    }
}
