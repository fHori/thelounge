import socket from "../socket";
import {store} from "../store";

socket.on("bouncer:list", function (bouncers) {
	store.commit("bouncers", bouncers);
});
