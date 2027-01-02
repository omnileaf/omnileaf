import com.sun.jdi.Bootstrap;
import com.sun.jdi.Method;
import com.sun.jdi.VirtualMachine;
import com.sun.jdi.connect.AttachingConnector;
import com.sun.jdi.event.BreakpointEvent;
import com.sun.jdi.event.EventSet;
import com.sun.jdi.request.EventRequest;

/** Holds the thread that next reaches a method until this program's input ends, asking Android for that one stop only: jdb also asks for a stop at every thread's start and end, after which Android's debugging agent can wait for good. */
public final class AnswerHolder {
  private static final String BY_PORT = "com.sun.jdi.SocketAttach";

  private AnswerHolder() {}

  public static void main(String[] args) throws Exception {
    VirtualMachine app = attachTo(args[0]);
    Method method = onlyMethod(app, args[1], args[2]);
    var stop = app.eventRequestManager().createBreakpointRequest(method.location());
    stop.setSuspendPolicy(EventRequest.SUSPEND_EVENT_THREAD);
    stop.enable();
    System.out.println("Set breakpoint");
    sayWhenHit(app);
    System.in.transferTo(java.io.OutputStream.nullOutputStream());
    app.dispose();
  }

  private static VirtualMachine attachTo(String port) throws Exception {
    AttachingConnector connector =
        Bootstrap.virtualMachineManager().attachingConnectors().stream()
            .filter(each -> each.name().equals(BY_PORT))
            .findFirst()
            .orElseThrow();
    var options = connector.defaultArguments();
    options.get("hostname").setValue("localhost");
    options.get("port").setValue(port);
    return connector.attach(options);
  }

  private static Method onlyMethod(VirtualMachine app, String type, String name) {
    var methods =
        app.classesByName(type).stream().flatMap(each -> each.methodsByName(name).stream()).toList();
    if (methods.size() != 1) {
      throw new IllegalArgumentException(
          "the app has " + methods.size() + " methods " + type + "." + name);
    }
    return methods.getFirst();
  }

  private static void sayWhenHit(VirtualMachine app) {
    var listening =
        new Thread(
            () -> {
              try {
                while (!isHit(app.eventQueue().remove())) {}
                System.out.println("Breakpoint hit");
              } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
              }
            });
    listening.setDaemon(true);
    listening.start();
  }

  private static boolean isHit(EventSet events) {
    return events.stream().anyMatch(BreakpointEvent.class::isInstance);
  }
}
